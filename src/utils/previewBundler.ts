import { transform } from 'sucrase';
import type { BuildStatusSummary, DiagnosticIssue } from '../types/craftsite';

export interface VirtualFileEntry {
  path: string;
  mimeType: string;
  encoding: 'utf8' | 'base64';
  content: string;
}

/**
 * Resolves a relative reference (e.g. "../css/style.css" from "blog/post.html")
 * against the current file's directory.
 */
export function resolveRelativeAssetPath(
  currentFilePath: string,
  refPath: string
): string {
  const cleanRef = refPath.split('?')[0].split('#')[0].trim();
  if (!cleanRef) return '';
  if (cleanRef.startsWith('/')) {
    return cleanRef.replace(/^\/+/, '');
  }
  const baseDirParts = currentFilePath.split('/');
  baseDirParts.pop(); // remove filename
  const refParts = cleanRef.split('/');
  const resolved = [...baseDirParts];
  for (const part of refParts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (resolved.length > 0) resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

function isExternalOrSpecialUri(uri: string): boolean {
  return (
    !uri ||
    uri.startsWith('http://') ||
    uri.startsWith('https://') ||
    uri.startsWith('//') ||
    uri.startsWith('data:') ||
    uri.startsWith('blob:') ||
    uri.startsWith('mailto:') ||
    uri.startsWith('tel:') ||
    uri.startsWith('#') ||
    uri.startsWith('javascript:')
  );
}

function toDataUrl(file: VirtualFileEntry, mimeOverride?: string, textOverride?: string): string {
  const mime = mimeOverride || file.mimeType;
  if (file.encoding === 'base64' && textOverride === undefined) {
    return `data:${mime};base64,${file.content}`;
  }
  const encoded = encodeURIComponent(textOverride ?? file.content);
  return `data:${mime};charset=utf-8,${encoded}`;
}

function utf8ToBase64(str: string): string {
  if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(str);
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += 0x8000) {
      chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
    }
    return btoa(chunks.join(''));
  }
  const maybeBuffer = (
    globalThis as {
      Buffer?: { from: (input: string, enc: string) => { toString: (enc: string) => string } };
    }
  ).Buffer;
  if (maybeBuffer) {
    return maybeBuffer.from(str, 'utf8').toString('base64');
  }
  return btoa(unescape(encodeURIComponent(str)));
}

function toJsDataUrl(code: string): string {
  return `data:application/javascript;base64,${utf8ToBase64(code)}`;
}

/**
 * Resolves which HTML file corresponds to a requested pagePath (e.g., "", "about", "blog/post").
 */
export function resolveHtmlFileForPage(
  filesMap: Map<string, VirtualFileEntry>,
  pagePath = ''
): VirtualFileEntry | null {
  const normalized = pagePath.trim().replace(/^\/+|\/+$/g, '');
  const candidates = normalized
    ? [normalized, `${normalized}.html`, `${normalized}/index.html`]
    : ['index.html', 'index.htm'];

  for (const candidate of candidates) {
    const found = filesMap.get(candidate);
    if (
      found &&
      (found.mimeType === 'text/html' ||
        candidate.endsWith('.html') ||
        candidate.endsWith('.htm'))
    ) {
      return found;
    }
  }
  return null;
}

/**
 * Lightweight SCSS/Sass compiler: substitutes $variables and flattens nested
 * CSS selectors (including `&` parent references) while preserving @media/@keyframes.
 */
export function preprocessCssSyntax(css: string, filePath: string): string {
  if (!/\.(scss|sass)$/i.test(filePath)) return css;

  // Strip // single-line comments outside URLs
  let src = css.replace(/(^|[^:])\/\/[^\n]*/g, '$1');

  // Collect $var: value; definitions
  const vars = new Map<string, string>();
  src = src.replace(/^\s*(\$[a-zA-Z0-9_-]+)\s*:\s*([^;\n]+);/gm, (_full, name: string, val: string) => {
    vars.set(name, val.trim());
    return '';
  });

  // Substitute $variables (longest names first)
  const varNames = [...vars.keys()].sort((a, b) => b.length - a.length);
  for (const name of varNames) {
    const val = vars.get(name)!;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    src = src.replace(new RegExp(`${escaped}(?![a-zA-Z0-9_-])`, 'g'), val);
  }

  // Flatten nested selectors iteratively
  const flattenBlock = (input: string, parentSelector = ''): string => {
    const out: string[] = [];
    let i = 0;
    const len = input.length;
    const ownDecls: string[] = [];

    const skipWs = () => {
      while (i < len && /\s/.test(input[i])) i += 1;
    };

    while (i < len) {
      skipWs();
      if (i >= len) break;

      // Read up to next { or ;
      const start = i;
      let braceIdx = -1;
      let semiIdx = -1;
      let inStr: string | null = null;
      while (i < len) {
        const ch = input[i];
        if (inStr) {
          if (ch === '\\') {
            i += 2;
            continue;
          }
          if (ch === inStr) inStr = null;
          i += 1;
          continue;
        }
        if (ch === '"' || ch === "'") {
          inStr = ch;
          i += 1;
          continue;
        }
        if (ch === '{') {
          braceIdx = i;
          break;
        }
        if (ch === ';') {
          semiIdx = i;
          break;
        }
        i += 1;
      }

      if (semiIdx !== -1) {
        const decl = input.slice(start, semiIdx + 1).trim();
        if (decl) {
          if (parentSelector) {
            ownDecls.push(decl);
          } else {
            out.push(decl);
          }
        }
        i = semiIdx + 1;
        continue;
      }

      if (braceIdx !== -1) {
        const selector = input.slice(start, braceIdx).trim();
        // Find matching }
        let depth = 1;
        let j = braceIdx + 1;
        inStr = null;
        while (j < len && depth > 0) {
          const ch = input[j];
          if (inStr) {
            if (ch === '\\') {
              j += 2;
              continue;
            }
            if (ch === inStr) inStr = null;
            j += 1;
            continue;
          }
          if (ch === '"' || ch === "'") inStr = ch;
          else if (ch === '{') depth += 1;
          else if (ch === '}') depth -= 1;
          j += 1;
        }
        const inner = input.slice(braceIdx + 1, Math.max(braceIdx + 1, j - 1));
        i = j;

        if (/^@(?:keyframes|-webkit-keyframes|font-face)/i.test(selector)) {
          out.push(`${selector} {\n${inner}\n}`);
        } else if (/^@media|^@supports/i.test(selector)) {
          out.push(`${selector} {\n${flattenBlock(inner, parentSelector)}\n}`);
        } else {
          const combined = !parentSelector
            ? selector
            : selector
                .split(',')
                .map((sub) => {
                  const s = sub.trim();
                  return parentSelector
                    .split(',')
                    .map((p) => {
                      const pt = p.trim();
                      if (s.includes('&')) return s.replace(/&/g, pt);
                      if (s.startsWith(':')) return `${pt}${s}`;
                      return `${pt} ${s}`;
                    })
                    .join(', ');
                })
                .join(', ');
          out.push(flattenBlock(inner, combined));
        }
        continue;
      }

      const tail = input.slice(start).trim();
      if (tail) {
        if (parentSelector) ownDecls.push(tail);
        else out.push(tail);
      }
      break;
    }

    if (parentSelector && ownDecls.length > 0) {
      out.unshift(`${parentSelector} {\n  ${ownDecls.join('\n  ')}\n}`);
    }
    return out.filter(Boolean).join('\n');
  };

  return flattenBlock(src);
}

/**
 * Inlines CSS `url(...)` assets when they reference project files.
 */
function rewriteCssUrls(
  cssContent: string,
  cssFilePath: string,
  filesMap: Map<string, VirtualFileEntry>
): string {
  const preprocessed = preprocessCssSyntax(cssContent, cssFilePath);
  const cleaned = preprocessed
    .replace(/@import\s+["']tailwindcss["']\s*;/gi, '')
    .replace(/@tailwind\s+(?:base|components|utilities)\s*;/gi, '');

  return cleaned.replace(
    /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
    (full, quote, rawRef) => {
      if (isExternalOrSpecialUri(rawRef)) return full;
      const resolved = resolveRelativeAssetPath(cssFilePath, rawRef);
      const target = filesMap.get(resolved);
      if (!target) return full;
      return `url(${quote}${toDataUrl(target)}${quote})`;
    }
  );
}

const MODULE_TRY_EXTENSIONS = [
  '',
  '.tsx',
  '.ts',
  '.jsx',
  '.js',
  '.mjs',
  '.mts',
  '/index.tsx',
  '/index.ts',
  '/index.jsx',
  '/index.js',
  '/index.mjs',
];

function resolveProjectModule(
  fromPath: string,
  specifier: string,
  filesMap: Map<string, VirtualFileEntry>
): VirtualFileEntry | null {
  if (!specifier.startsWith('./') && !specifier.startsWith('../') && !specifier.startsWith('/')) {
    return null;
  }
  const baseResolved = resolveRelativeAssetPath(fromPath, specifier);
  for (const ext of MODULE_TRY_EXTENSIONS) {
    const candidate = ext ? `${baseResolved}${ext}` : baseResolved;
    const found = filesMap.get(candidate);
    if (found) return found;
  }
  return null;
}

const DEFAULT_ESM_IMPORTS: Record<string, string> = {
  react: 'https://esm.sh/react@19.0.0',
  'react/': 'https://esm.sh/react@19.0.0/',
  'react/jsx-runtime': 'https://esm.sh/react@19.0.0/jsx-runtime',
  'react/jsx-dev-runtime': 'https://esm.sh/react@19.0.0/jsx-runtime',
  'react-dom': 'https://esm.sh/react-dom@19.0.0',
  'react-dom/': 'https://esm.sh/react-dom@19.0.0/',
  'react-dom/client': 'https://esm.sh/react-dom@19.0.0/client',
  'lucide-react': 'https://esm.sh/lucide-react@0.475.0?external=react',
  'framer-motion': 'https://esm.sh/framer-motion@12.0.0?external=react,react-dom',
  motion: 'https://esm.sh/motion@12.0.0?external=react,react-dom',
  'motion/react': 'https://esm.sh/motion@12.0.0/react?external=react,react-dom',
  three: 'https://esm.sh/three@0.172.0',
  'three/': 'https://esm.sh/three@0.172.0/',
  clsx: 'https://esm.sh/clsx@2.1.1',
  'tailwind-merge': 'https://esm.sh/tailwind-merge@3.0.1',
  'canvas-confetti': 'https://esm.sh/canvas-confetti@1.9.3',
  recharts: 'https://esm.sh/recharts@2.15.0?external=react,react-dom',
  zustand: 'https://esm.sh/zustand@5.0.3?external=react',
  gsap: 'https://esm.sh/gsap@3.12.7',
  'gsap/': 'https://esm.sh/gsap@3.12.7/',
  'pixi.js': 'https://esm.sh/pixi.js@8.6.6',
  phaser: 'https://esm.sh/phaser@3.87.0',
  '@babylonjs/core': 'https://esm.sh/@babylonjs/core@7.45.0',
  'chart.js': 'https://esm.sh/chart.js@4.4.7/auto',
  'chart.js/auto': 'https://esm.sh/chart.js@4.4.7/auto',
  '@tanstack/react-table': 'https://esm.sh/@tanstack/react-table@8.20.6?external=react,react-dom',
};

function getBarePackageBase(specifier: string): string {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.slice(0, 2).join('/');
  }
  return specifier.split('/')[0];
}

function resolveExternalImportUrl(specifier: string, usesReact: boolean): string {
  if (DEFAULT_ESM_IMPORTS[specifier]) {
    return DEFAULT_ESM_IMPORTS[specifier];
  }
  const base = getBarePackageBase(specifier);
  if (DEFAULT_ESM_IMPORTS[base]) {
    const baseUrl = DEFAULT_ESM_IMPORTS[base];
    const subpath = specifier.slice(base.length);
    if (!subpath) return baseUrl;
    const [urlWithoutQuery, query] = baseUrl.split('?');
    return `${urlWithoutQuery}${subpath}${query ? `?${query}` : ''}`;
  }
  const suffix = usesReact ? '?external=react,react-dom' : '';
  return `https://esm.sh/${specifier}${suffix}`;
}

function isCssLikePath(filePath: string): boolean {
  return /\.(css|scss|sass|less)$/i.test(filePath);
}

function isModuleScriptPath(filePath: string): boolean {
  return /\.(tsx|ts|jsx|js|mjs|mts|cts)$/i.test(filePath);
}

function usesTailwindFeatures(files: VirtualFileEntry[]): boolean {
  return files.some(
    (f) =>
      f.encoding === 'utf8' &&
      (/@import\s+["']tailwindcss["']|@tailwind\s+(?:base|components|utilities)/i.test(
        f.content
      ) ||
        (/\.(html|tsx|jsx)$/i.test(f.path) &&
          /class(?:Name)?=["'][^"']*\b(?:flex|grid|bg-(?:zinc|slate|gray|blue|emerald|neutral|indigo|rose|amber|stone)-|text-(?:xs|sm|lg|xl|2xl|3xl|4xl)|rounded-|p-\d|px-\d|py-\d)/i.test(
            f.content
          )))
  );
}

/**
 * Compiles an ES module / TS / TSX / JSX / CSS project entry file and all its
 * transitive local dependencies into a self-contained data-URI module graph.
 */
function compileVirtualModuleEntry(
  entryPath: string,
  filesMap: Map<string, VirtualFileEntry>,
  usesReact: boolean
): { dataUrl: string; externalPackages: Set<string>; diagnostics: string[] } {
  const compiledCache = new Map<string, string>();
  const visiting = new Set<string>();
  const externalPackages = new Set<string>();
  const diagnostics: string[] = [];

  if (usesReact) {
    externalPackages.add('react');
    externalPackages.add('react/jsx-runtime');
    externalPackages.add('react-dom');
    externalPackages.add('react-dom/client');
  }

  const compileFile = (file: VirtualFileEntry): string => {
    const cached = compiledCache.get(file.path);
    if (cached) return cached;

    if (visiting.has(file.path)) {
      // Break circular import gracefully with empty stub
      return toJsDataUrl(`export default {};`);
    }
    visiting.add(file.path);

    let resultUrl = '';

    if (isCssLikePath(file.path)) {
      const processedCss = rewriteCssUrls(file.content, file.path, filesMap);
      const injectorCode = `(function(){
  var existing = document.querySelector('style[data-craftsite-mod="${file.path.replace(/"/g, '')}"]');
  var style = existing || document.createElement('style');
  style.setAttribute('data-craftsite-mod', ${JSON.stringify(file.path)});
  style.textContent = ${JSON.stringify(processedCss)};
  if (!existing) document.head.appendChild(style);
})();
export default ${JSON.stringify(processedCss)};`;
      resultUrl = toJsDataUrl(injectorCode);
    } else if (file.path.endsWith('.json')) {
      resultUrl = toJsDataUrl(`export default ${file.content || '{}'};`);
    } else if (!isModuleScriptPath(file.path)) {
      // Binary/image/SVG asset imported directly inside JS/TSX (e.g. import logo from './logo.svg')
      resultUrl = toJsDataUrl(`export default ${JSON.stringify(toDataUrl(file))};`);
    } else {
      let jsCode = file.content;
      const isTs = /\.(ts|tsx|mts|cts)$/i.test(file.path);
      const isJsx = /\.(tsx|jsx)$/i.test(file.path) || (file.path.endsWith('.js') && /<[A-Za-z][A-Za-z0-9.]*[\s/>]/.test(file.content));

      if (isTs || isJsx) {
        try {
          const transformed = transform(file.content, {
            transforms: [...(isTs ? (['typescript'] as const) : []), ...(isJsx ? (['jsx'] as const) : [])],
            jsxRuntime: 'automatic',
            production: true,
            filePath: file.path,
          });
          jsCode = transformed.code;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          diagnostics.push(`Syntax error in ${file.path}: ${msg}`);
          jsCode = `console.error(${JSON.stringify(`[CraftSite Transpile Error in ${file.path}] ${msg}`)});`;
        }
      }

      const rewriteSpecifier = (specifier: string): string => {
        if (isExternalOrSpecialUri(specifier)) return specifier;
        const target = resolveProjectModule(file.path, specifier, filesMap);
        if (target) {
          return compileFile(target);
        }
        // Treat non-relative specifier as external npm package mapped via importmap
        if (!specifier.startsWith('./') && !specifier.startsWith('../') && !specifier.startsWith('/')) {
          externalPackages.add(specifier);
          return specifier;
        }
        diagnostics.push(`Unresolved local module "${specifier}" imported from ${file.path}`);
        return toJsDataUrl(`console.warn(${JSON.stringify(`Missing module ${specifier}`)}); export default {};`);
      };

      // Rewrite static ES import/export specifiers and dynamic import('...')
      jsCode = jsCode
        .replace(
          /(\b(?:import|export)\b[^;'"]*?\bfrom\s*)(["'])([^"']+)\2/g,
          (_full, prefix, _quote, spec) => `${prefix}${JSON.stringify(rewriteSpecifier(spec))}`
        )
        .replace(
          /(\bimport\s*)(["'])([^"']+)\2/g,
          (_full, prefix, _quote, spec) => `${prefix}${JSON.stringify(rewriteSpecifier(spec))}`
        )
        .replace(
          /(\bimport\s*\(\s*)(["'])([^"']+)\2(\s*\))/g,
          (_full, prefix, _quote, spec, suffix) => `${prefix}${JSON.stringify(rewriteSpecifier(spec))}${suffix}`
        );

      resultUrl = toJsDataUrl(jsCode);
    }

    visiting.delete(file.path);
    compiledCache.set(file.path, resultUrl);
    return resultUrl;
  };

  const entryFile = filesMap.get(entryPath);
  const dataUrl = entryFile ? compileFile(entryFile) : toJsDataUrl('');
  return { dataUrl, externalPackages, diagnostics };
}

export function buildSynthesizedReactHostHtml(
  filesMap: Map<string, VirtualFileEntry>
): VirtualFileEntry | null {
  const candidates = [
    'src/main.tsx',
    'src/main.jsx',
    'src/main.ts',
    'src/main.js',
    'src/index.tsx',
    'src/index.jsx',
    'src/App.tsx',
    'src/App.jsx',
    'App.tsx',
    'App.jsx',
    'main.tsx',
    'main.js',
  ];
  const entry = candidates.map((c) => filesMap.get(c)).find(Boolean);
  if (!entry) return null;

  let scriptSrc = `/${entry.path}`;
  let bootstrapInline = '';
  if (/^(?:src\/)?App\.(?:tsx|jsx)$/i.test(entry.path)) {
    const virtualBootPath = 'src/__craftsite_boot__.tsx';
    const importRel = entry.path.startsWith('src/') ? `./${entry.path.slice(4)}` : `./${entry.path}`;
    filesMap.set(virtualBootPath, {
      path: virtualBootPath,
      mimeType: 'text/tsx',
      encoding: 'utf8',
      content: `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '${importRel}';
const rootEl = document.getElementById('root') || document.body.appendChild(document.createElement('div'));
rootEl.id = 'root';
createRoot(rootEl).render(<App />);`,
    });
    scriptSrc = `/${virtualBootPath}`;
  }

  return {
    path: 'index.html',
    mimeType: 'text/html',
    encoding: 'utf8',
    content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CraftSite Preview</title>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="${scriptSrc}"></script>${bootstrapInline}
</body>
</html>`,
  };
}

/**
 * Bundles an HTML page (including static HTML/CSS/JS, Tailwind, Three.js,
 * and full React/Vite TS/TSX/JSX ES module projects) into a self-contained HTML
 * string suitable for a sandboxed iframe `srcDoc`.
 */
export function bundlePageToSrcDoc(
  files: VirtualFileEntry[],
  pagePath = '',
  options?: {
    slugPrefix?: string;
    messageChannel?: 'craftsite-preview-nav' | 'craftsite-published-nav';
  }
): { html: string; resolvedPath: string | null; notFound: boolean; diagnostics?: string[] } {
  const filesMap = new Map<string, VirtualFileEntry>();
  for (const f of files) {
    filesMap.set(f.path.replace(/^\/+/, ''), f);
  }

  let targetHtml = resolveHtmlFileForPage(filesMap, pagePath);
  if (!targetHtml && (!pagePath || pagePath === 'index.html')) {
    targetHtml = buildSynthesizedReactHostHtml(filesMap);
  }

  if (!targetHtml) {
    return {
      notFound: true,
      resolvedPath: null,
      html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Page Not Found</title>
<style>
  body { font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #fafafa; color: #09090b; }
  .box { max-width: 440px; padding: 32px; border: 1px solid #e4e4e7; border-radius: 12px; background: #ffffff; text-align: center; }
  h1 { margin: 0 0 8px; font-size: 20px; }
  p { margin: 0; font-size: 14px; color: #52525b; line-height: 1.5; }
</style>
</head>
<body>
  <div class="box">
    <h1>404 — Page not found</h1>
    <p>No HTML page or React entry matched "${pagePath || 'index.html'}" in this project.</p>
  </div>
</body>
</html>`,
    };
  }

  let html = targetHtml.content;
  const allDiagnostics: string[] = [];
  const allFilesList = Array.from(filesMap.values());
  const usesReact = allFilesList.some(
    (f) =>
      f.encoding === 'utf8' &&
      (/\.(tsx|jsx)$/i.test(f.path) || /from\s+['"]react(?:-dom)?(?:\/[^'"]*)?['"]/.test(f.content))
  );
  const needsTailwindCdn =
    usesTailwindFeatures(allFilesList) &&
    !/cdn\.tailwindcss\.com|@tailwindcss\/browser/i.test(html);

  const collectedExternals = new Set<string>();
  if (usesReact) {
    collectedExternals.add('react');
    collectedExternals.add('react/jsx-runtime');
    collectedExternals.add('react-dom');
    collectedExternals.add('react-dom/client');
  }

  // Replace <link rel="stylesheet" href="...">
  html = html.replace(
    /<link\b([^>]*?)href=(["'])([^"']+)\2([^>]*)>/gi,
    (full, pre, quote, href, post) => {
      if (isExternalOrSpecialUri(href)) return full;
      const isStylesheet = /rel=(["'])stylesheet\1/i.test(pre + post);
      const resolved = resolveRelativeAssetPath(targetHtml.path, href);
      const file = filesMap.get(resolved);
      if (!file) return full;
      if (isStylesheet) {
        const processedCss = rewriteCssUrls(file.content, file.path, filesMap);
        return `<style data-craftsite-src="${file.path}">\n${processedCss}\n</style>`;
      }
      return `<link${pre}href=${quote}${toDataUrl(file)}${quote}${post}>`;
    }
  );

  // Replace <script src="..."></script> (including type="module" Vite/React/TSX entrypoints!)
  html = html.replace(
    /<script\b([^>]*?)src=(["'])([^"']+)\2([^>]*)>\s*<\/script>/gi,
    (full, pre, quote, src, post) => {
      if (isExternalOrSpecialUri(src)) return full;
      const resolved = resolveRelativeAssetPath(targetHtml.path, src);
      const file = filesMap.get(resolved);
      if (!file) return full;

      const isModule =
        /type=(["'])module\1/i.test(pre + post) ||
        /\.(tsx|ts|jsx|mjs|mts)$/i.test(file.path) ||
        (/\bimport\s+/.test(file.content) && /\bfrom\s+['"]/.test(file.content));

      if (isModule) {
        const compiled = compileVirtualModuleEntry(file.path, filesMap, usesReact);
        compiled.externalPackages.forEach((p) => collectedExternals.add(p));
        allDiagnostics.push(...compiled.diagnostics);
        const typeAttr = /type=/i.test(pre + post) ? '' : ' type="module"';
        return `<script${pre}${typeAttr} src=${quote}${compiled.dataUrl}${quote}${post}></script>`;
      }

      return `<script${pre}${post} data-craftsite-src="${file.path}">\n${file.content}\n</script>`;
    }
  );

  // Compile any inline <script type="text/babel"> or inline JSX/TS module scripts
  html = html.replace(
    /<script\b([^>]*?)type=(["'])(module|text\/babel)\2([^>]*)>([\s\S]*?)<\/script>/gi,
    (full, pre, quote, scriptType, post, body) => {
      if (!body.trim()) return full;
      if (scriptType.toLowerCase() === 'text/babel' || /\bimport\s+.*from\s+['"]|from\s+['"]react/.test(body) || /<[A-Z][A-Za-z0-9]*[\s/>]/.test(body)) {
        const inlineVirtualPath = `__inline_${collectedExternals.size}__.tsx`;
        filesMap.set(inlineVirtualPath, {
          path: inlineVirtualPath,
          mimeType: 'text/tsx',
          encoding: 'utf8',
          content: body,
        });
        const compiled = compileVirtualModuleEntry(inlineVirtualPath, filesMap, usesReact || /react/i.test(body));
        compiled.externalPackages.forEach((p) => collectedExternals.add(p));
        allDiagnostics.push(...compiled.diagnostics);
        return `<script${pre} type="module" src=${quote}${compiled.dataUrl}${quote}${post}></script>`;
      }
      return full;
    }
  );

  // Replace <img src="...">, <source src="...">, <video poster="...">
  html = html.replace(
    /(?<![-\w])(src|poster)=(["'])([^"']+)\2/gi,
    (full, attr, quote, ref) => {
      if (isExternalOrSpecialUri(ref)) return full;
      const resolved = resolveRelativeAssetPath(targetHtml.path, ref);
      const file = filesMap.get(resolved);
      if (!file) return full;
      return `${attr}=${quote}${toDataUrl(file)}${quote}`;
    }
  );

  // Inject importmap & Tailwind CDN (before first script module) when needed
  const headInjections: string[] = [];
  if (needsTailwindCdn) {
    headInjections.push('<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>');
  }
  if (collectedExternals.size > 0 && !/<script\b[^>]*type=(["'])importmap\1/i.test(html)) {
    const importsObj: Record<string, string> = {};
    for (const spec of collectedExternals) {
      importsObj[spec] = resolveExternalImportUrl(spec, usesReact);
    }
    if (usesReact) {
      importsObj['react/'] = DEFAULT_ESM_IMPORTS['react/'];
      importsObj['react-dom/'] = DEFAULT_ESM_IMPORTS['react-dom/'];
    }
    headInjections.push(
      `<script type="importmap">\n${JSON.stringify({ imports: importsObj }, null, 2)}\n</script>`
    );
  }

  const channel = options?.messageChannel || 'craftsite-preview-nav';
  const isEditorPreview = channel === 'craftsite-preview-nav';

  if (isEditorPreview) {
    headInjections.push(`<script>
(function(){
  function formatArg(a) {
    if (a instanceof Error) return a.message;
    if (typeof a === 'object' && a !== null) {
      try { return JSON.stringify(a); } catch (_) { return String(a); }
    }
    return String(a);
  }
  function sendLog(level, message, source) {
    try {
      window.parent.postMessage({
        type: 'craftsite-preview-console',
        level: level,
        message: String(message || '').slice(0, 800),
        source: source || ''
      }, '*');
    } catch (_) {}
  }
  window.addEventListener('error', function(e) {
    sendLog('error', e.message || 'Runtime script error', e.filename ? (e.filename + ':' + e.lineno) : '');
  });
  window.addEventListener('unhandledrejection', function(e) {
    var reason = e.reason && e.reason.message ? e.reason.message : String(e.reason || 'Unhandled promise rejection');
    sendLog('error', reason, 'Promise');
  });
  var origErr = console.error;
  console.error = function() {
    try {
      var parts = Array.prototype.slice.call(arguments).map(formatArg);
      sendLog('error', parts.join(' '), 'console.error');
    } catch (_) {}
    if (origErr) return origErr.apply(console, arguments);
  };
  var origWarn = console.warn;
  console.warn = function() {
    try {
      var parts = Array.prototype.slice.call(arguments).map(formatArg);
      sendLog('warn', parts.join(' '), 'console.warn');
    } catch (_) {}
    if (origWarn) return origWarn.apply(console, arguments);
  };
  var origLog = console.log;
  console.log = function() {
    try {
      var parts = Array.prototype.slice.call(arguments).map(formatArg);
      sendLog('info', parts.join(' '), 'console.log');
    } catch (_) {}
    if (origLog) return origLog.apply(console, arguments);
  };
  ${allDiagnostics.length > 0 ? `sendLog('error', ${JSON.stringify(allDiagnostics.join(' | '))}, 'bundler');` : ''}
})();
</script>`);
  }

  if (headInjections.length > 0) {
    const injectionBlock = headInjections.join('\n');
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head([^>]*)>/i, `<head$1>\n${injectionBlock}`);
    } else {
      html = `${injectionBlock}\n${html}`;
    }
  }

  // Inject multi-page relative navigation interceptor
  const navBridge = `<script>
(function(){
  document.addEventListener('click', function(e) {
    var a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href) return;
    if (href.startsWith('#')) return;
    if (/^(https?:|mailto:|tel:|javascript:)/i.test(href)) {
      if (/^https?:/i.test(href)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
      return;
    }
    e.preventDefault();
    window.parent.postMessage({
      type: '${channel}',
      href: href,
      currentPath: ${JSON.stringify(targetHtml.path)}
    }, '*');
  });
})();
</script>`;

  if (/<\/body>/i.test(html)) {
    html = html.replace(/<\/body>/i, `${navBridge}\n</body>`);
  } else {
    html += `\n${navBridge}`;
  }

  return {
    html,
    resolvedPath: targetHtml.path,
    notFound: false,
    ...(allDiagnostics.length > 0 ? { diagnostics: allDiagnostics } : {}),
  };
}

/**
 * Performs comprehensive, truthful static + bundler diagnostics across a CraftSite project.
 * Reports exact transpilation syntax errors, invalid JSON, broken relative imports/assets,
 * and runtime caveats (e.g. SSR-only server imports).
 */
export function validateProjectDiagnostics(
  files: VirtualFileEntry[],
  pagePath = ''
): {
  errors: DiagnosticIssue[];
  warnings: DiagnosticIssue[];
  problems: DiagnosticIssue[];
  buildStatus: BuildStatusSummary;
} {
  const errors: DiagnosticIssue[] = [];
  const warnings: DiagnosticIssue[] = [];
  const problems: DiagnosticIssue[] = [];
  const filesMap = new Map<string, VirtualFileEntry>();
  for (const f of files) {
    filesMap.set(f.path.replace(/^\/+/, ''), f);
  }

  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  if (files.length === 0) {
    errors.push({
      id: nextId('err'),
      severity: 'error',
      category: 'entry',
      message: 'Project has no source files yet.',
      suggestion: 'Generate a website or create index.html to preview.',
    });
  }

  let entryFile = resolveHtmlFileForPage(filesMap, pagePath);
  if (!entryFile && (!pagePath || pagePath === 'index.html')) {
    entryFile = buildSynthesizedReactHostHtml(filesMap);
  }

  if (files.length > 0 && !entryFile) {
    errors.push({
      id: nextId('err'),
      severity: 'error',
      category: 'entry',
      message: `No HTML entry page or React App entrypoint found for "${pagePath || 'index.html'}".`,
      suggestion: 'Ensure index.html or src/main.tsx / src/App.tsx exists.',
    });
  }

  for (const file of files) {
    if (file.encoding !== 'utf8') continue;

    // JSON validation
    if (/\.json$/i.test(file.path)) {
      try {
        JSON.parse(file.content);
      } catch (err) {
        errors.push({
          id: nextId('err'),
          severity: 'error',
          category: 'json',
          filePath: file.path,
          message: `Invalid JSON in ${file.path}: ${err instanceof Error ? err.message : 'Syntax error'}`,
          suggestion: 'Fix trailing commas, quotes, or brackets in the JSON file.',
        });
      }
      continue;
    }

    // TypeScript / JSX / TSX transpilation check
    if (isModuleScriptPath(file.path)) {
      const isTs = /\.(ts|tsx|mts|cts)$/i.test(file.path);
      const isJsx =
        /\.(tsx|jsx)$/i.test(file.path) ||
        (file.path.endsWith('.js') && /<[A-Za-z][A-Za-z0-9.]*[\s/>]/.test(file.content));
      let transpiled = file.content;
      if (isTs || isJsx) {
        try {
          transpiled = transform(file.content, {
            transforms: [...(isTs ? (['typescript'] as const) : []), ...(isJsx ? (['jsx'] as const) : [])],
            jsxRuntime: 'automatic',
            production: true,
            filePath: file.path,
          }).code;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const lineMatch = msg.match(/\((\d+):\d+\)/);
          errors.push({
            id: nextId('err'),
            severity: 'error',
            category: 'syntax',
            filePath: file.path,
            line: lineMatch ? Number(lineMatch[1]) : undefined,
            message: `Syntax/transpile error in ${file.path}: ${msg}`,
            suggestion: 'Inspect highlighted syntax near the reported line or click Fix with AI.',
          });
          continue;
        }
      }

      // Check relative imports inside script
      const importRegex = /\b(?:import|export)\b[^;'"]*?\bfrom\s*(["'])(\.\.?\/[^"']+)\1|\bimport\s*(["'])(\.\.?\/[^"']+)\3/g;
      let imp: RegExpExecArray | null;
      while ((imp = importRegex.exec(transpiled)) !== null) {
        const spec = imp[2] || imp[4];
        if (spec && !resolveProjectModule(file.path, spec, filesMap)) {
          errors.push({
            id: nextId('err'),
            severity: 'error',
            category: 'import',
            filePath: file.path,
            message: `Missing local module "${spec}" imported by ${file.path}`,
            suggestion: `Create "${spec}" or fix the relative import path in ${file.path}.`,
          });
        }
      }

      // Detect SSR / Node-only patterns that cannot run inside a browser iframe
      if (/from\s+['"](?:node:)?(?:fs|path|child_process|http|https|net|crypto)|next\/headers|next\/server|^\s*['"]use server['"]/m.test(file.content)) {
        problems.push({
          id: nextId('prob'),
          severity: 'problem',
          category: 'runtime-compatibility',
          filePath: file.path,
          message: `Server-only import or directive detected in ${file.path}. CraftSite runs client-side web bundles in the browser preview.`,
          suggestion: 'Replace Node/Next server-only calls with browser APIs or client-side mock/storage helpers.',
        });
      }
    }

    // Check HTML broken relative href / src references
    if (/\.(html|htm)$/i.test(file.path)) {
      const assetRefs = [
        ...file.content.matchAll(/<link\b[^>]*?href=(["'])([^"']+)\1/gi),
        ...file.content.matchAll(/<script\b[^>]*?src=(["'])([^"']+)\1/gi),
        ...file.content.matchAll(/<img\b[^>]*?src=(["'])([^"']+)\1/gi),
      ];
      for (const match of assetRefs) {
        const ref = match[2];
        if (!ref || isExternalOrSpecialUri(ref)) continue;
        const resolved = resolveRelativeAssetPath(file.path, ref);
        if (resolved && !filesMap.get(resolved)) {
          warnings.push({
            id: nextId('warn'),
            severity: 'warning',
            category: 'missing-asset',
            filePath: file.path,
            message: `${file.path} references "${ref}" (resolved: ${resolved}), which is not in the project.`,
            suggestion: `Add "${resolved}" or update the path in ${file.path}.`,
          });
        }
      }
    }
  }

  // Also run full bundle check on target page to catch transitive bundler errors
  const bundled = bundlePageToSrcDoc(files, pagePath);
  if (bundled.diagnostics && bundled.diagnostics.length > 0) {
    for (const diag of bundled.diagnostics) {
      if (!errors.some((e) => diag.includes(e.message) || e.message.includes(diag))) {
        errors.push({
          id: nextId('err'),
          severity: 'error',
          category: 'bundler',
          message: diag,
        });
      }
    }
  }

  const ok = errors.length === 0 && !bundled.notFound;
  return {
    errors,
    warnings,
    problems,
    buildStatus: {
      ok,
      entryPath: bundled.resolvedPath,
      checkedAt: Date.now(),
      fileCount: files.length,
      errorCount: errors.length,
      warningCount: warnings.length,
      problemCount: problems.length,
      message: ok
        ? `Bundle check passed (${files.length} file${files.length === 1 ? '' : 's'}, entry: ${bundled.resolvedPath || 'index.html'}).`
        : `${errors.length} blocking error${errors.length === 1 ? '' : 's'} detected in build check.`,
    },
  };
}
