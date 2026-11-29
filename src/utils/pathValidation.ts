import { RESERVED_PLATFORM_SLUGS } from '../constants/plans.ts';

export interface PathValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

const INVALID_FILENAME_CHARS = /[<>:"|?*\x00-\x1F]/;

/**
 * Normalizes and validates a project-relative path, rejecting traversal,
 * absolute paths, illegal characters, and nesting beyond maxDepth.
 */
export function validateProjectPath(
  rawPath: string,
  maxDepth = 8
): PathValidationResult {
  if (!rawPath || typeof rawPath !== 'string') {
    return { valid: false, normalized: '', error: 'Path cannot be empty.' };
  }

  let cleaned = rawPath.trim().replace(/\\/g, '/');
  // Strip leading "./" or "/"
  cleaned = cleaned.replace(/^\.\//, '').replace(/^\/+/, '');
  // Collapse multiple slashes
  cleaned = cleaned.replace(/\/+/g, '/').replace(/\/+$/, '');

  if (!cleaned) {
    return { valid: false, normalized: '', error: 'Path cannot be root or empty.' };
  }

  if (INVALID_FILENAME_CHARS.test(cleaned)) {
    return {
      valid: false,
      normalized: '',
      error: 'Path contains unsupported characters (< > : " | ? * or control chars).',
    };
  }

  const segments = cleaned.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      return {
        valid: false,
        normalized: '',
        error: 'Path traversal segments ("." or "..") are not permitted.',
      };
    }
    if (segment.startsWith('__MACOSX') || segment === '.DS_Store') {
      return {
        valid: false,
        normalized: '',
        error: 'System metadata files are ignored.',
      };
    }
  }

  // Depth = number of folder levels + file segment; folder depth <= maxDepth
  if (segments.length > maxDepth + 1) {
    return {
      valid: false,
      normalized: '',
      error: `Nesting depth exceeds maximum of ${maxDepth} levels.`,
    };
  }

  return { valid: true, normalized: segments.join('/') };
}

/**
 * Converts a project path into a Firebase Realtime Database safe key
 * (no . # $ [ ] /).
 */
export function pathToRtdbId(normalizedPath: string): string {
  const bytes = new TextEncoder().encode(normalizedPath);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `f_${hex}`;
}

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

export function validateSiteSlug(raw: string): {
  valid: boolean;
  slug: string;
  error?: string;
} {
  const slug = normalizeSlug(raw);
  if (!slug || slug.length < 3) {
    return {
      valid: false,
      slug,
      error: 'Slug must be at least 3 characters (letters, numbers, hyphens).',
    };
  }
  if (slug.length > 48) {
    return {
      valid: false,
      slug,
      error: 'Slug cannot exceed 48 characters.',
    };
  }
  if (RESERVED_PLATFORM_SLUGS.has(slug)) {
    return {
      valid: false,
      slug,
      error: `"${slug}" is a reserved CraftSite platform route and cannot be published.`,
    };
  }
  return { valid: true, slug };
}

const TEXT_EXTENSIONS = new Set([
  'html',
  'htm',
  'css',
  'scss',
  'sass',
  'less',
  'styl',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'mts',
  'cts',
  'json',
  'jsonc',
  'svg',
  'md',
  'mdx',
  'markdown',
  'txt',
  'xml',
  'csv',
  'yaml',
  'yml',
  'toml',
  'ini',
  'conf',
  'env',
  'vue',
  'svelte',
  'astro',
  'sql',
  'py',
  'php',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'kts',
  'swift',
  'c',
  'cpp',
  'cc',
  'h',
  'hpp',
  'cs',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'bat',
  'graphql',
  'gql',
  'prisma',
  'glsl',
  'vert',
  'frag',
  'wgsl',
  'htaccess',
  'gitignore',
  'npmrc',
  'browserslistrc',
  'editorconfig',
  'prettierrc',
  'eslintrc',
  'webmanifest',
]);

const TEXT_FILENAMES = new Set([
  'dockerfile',
  'makefile',
  'procfile',
  'license',
  'readme',
  '.gitignore',
  '.htaccess',
  '.env',
  '.env.local',
  '.env.example',
  '.env.production',
  '.env.development',
  '.editorconfig',
  '.prettierrc',
  '.eslintrc',
  '.npmrc',
  '.browserslistrc',
]);

function getFileExtension(filePath: string): string {
  const baseName = filePath.split('/').pop()?.toLowerCase() || '';
  if (!baseName) return '';
  if (baseName.startsWith('.') && baseName.indexOf('.', 1) === -1) {
    return baseName.slice(1);
  }
  const idx = baseName.lastIndexOf('.');
  return idx >= 0 ? baseName.slice(idx + 1) : '';
}

export function isTextFilePath(filePath: string): boolean {
  const baseName = filePath.split('/').pop()?.toLowerCase() || '';
  if (TEXT_FILENAMES.has(baseName)) return true;
  if (baseName.startsWith('.env.')) return true;
  const ext = getFileExtension(filePath);
  return TEXT_EXTENSIONS.has(ext);
}

export function inferMimeType(filePath: string): string {
  const baseName = filePath.split('/').pop()?.toLowerCase() || '';
  if (TEXT_FILENAMES.has(baseName) || baseName.startsWith('.env.')) {
    return baseName.endsWith('rc') && !baseName.endsWith('npmrc')
      ? 'text/plain'
      : 'text/plain';
  }
  const ext = getFileExtension(filePath);
  const map: Record<string, string> = {
    html: 'text/html',
    htm: 'text/html',
    css: 'text/css',
    scss: 'text/x-scss',
    sass: 'text/x-sass',
    less: 'text/x-less',
    styl: 'text/plain',
    js: 'application/javascript',
    mjs: 'application/javascript',
    cjs: 'application/javascript',
    jsx: 'text/jsx',
    ts: 'application/typescript',
    tsx: 'text/tsx',
    mts: 'application/typescript',
    cts: 'application/typescript',
    json: 'application/json',
    jsonc: 'application/json',
    svg: 'image/svg+xml',
    md: 'text/markdown',
    mdx: 'text/markdown',
    markdown: 'text/markdown',
    txt: 'text/plain',
    xml: 'application/xml',
    yaml: 'application/x-yaml',
    yml: 'application/x-yaml',
    toml: 'application/toml',
    ini: 'text/plain',
    conf: 'text/plain',
    env: 'text/plain',
    vue: 'text/plain',
    svelte: 'text/plain',
    astro: 'text/plain',
    sql: 'application/sql',
    py: 'text/x-python',
    php: 'application/x-httpd-php',
    rb: 'text/x-ruby',
    go: 'text/x-go',
    rs: 'text/rust',
    java: 'text/x-java-source',
    kt: 'text/x-kotlin',
    kts: 'text/x-kotlin',
    swift: 'text/x-swift',
    c: 'text/x-c',
    cpp: 'text/x-c++src',
    cc: 'text/x-c++src',
    h: 'text/x-chdr',
    hpp: 'text/x-c++hdr',
    cs: 'text/x-csharp',
    sh: 'application/x-sh',
    bash: 'application/x-sh',
    zsh: 'application/x-sh',
    ps1: 'text/plain',
    bat: 'text/plain',
    graphql: 'application/graphql',
    gql: 'application/graphql',
    prisma: 'text/plain',
    glsl: 'text/plain',
    vert: 'text/plain',
    frag: 'text/plain',
    wgsl: 'text/plain',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    ico: 'image/x-icon',
    woff: 'font/woff',
    woff2: 'font/woff2',
    ttf: 'font/ttf',
    otf: 'font/otf',
    pdf: 'application/pdf',
    webmanifest: 'application/manifest+json',
  };
  return map[ext] || 'application/octet-stream';
}

export function inferMonacoLanguage(filePath: string): string {
  const baseName = filePath.split('/').pop()?.toLowerCase() || '';
  if (baseName === 'dockerfile') return 'dockerfile';
  if (baseName === '.prettierrc' || baseName === '.eslintrc') return 'json';
  if (baseName === '.gitignore' || baseName === '.htaccess' || baseName.startsWith('.env')) {
    return 'ini';
  }
  const ext = getFileExtension(filePath);
  const map: Record<string, string> = {
    html: 'html',
    htm: 'html',
    astro: 'html',
    vue: 'html',
    svelte: 'html',
    css: 'css',
    scss: 'scss',
    sass: 'scss',
    less: 'less',
    styl: 'css',
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    mts: 'typescript',
    cts: 'typescript',
    json: 'json',
    jsonc: 'json',
    md: 'markdown',
    mdx: 'markdown',
    markdown: 'markdown',
    svg: 'xml',
    xml: 'xml',
    yaml: 'yaml',
    yml: 'yaml',
    toml: 'ini',
    ini: 'ini',
    conf: 'ini',
    env: 'ini',
    sql: 'sql',
    py: 'python',
    php: 'php',
    rb: 'ruby',
    go: 'go',
    rs: 'rust',
    java: 'java',
    kt: 'kotlin',
    kts: 'kotlin',
    swift: 'swift',
    c: 'cpp',
    cpp: 'cpp',
    cc: 'cpp',
    h: 'cpp',
    hpp: 'cpp',
    cs: 'csharp',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    ps1: 'powershell',
    bat: 'bat',
    graphql: 'graphql',
    gql: 'graphql',
    prisma: 'prisma',
    glsl: 'cpp',
    vert: 'cpp',
    frag: 'cpp',
    wgsl: 'rust',
    txt: 'plaintext',
  };
  return map[ext] || 'plaintext';
}

export function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
