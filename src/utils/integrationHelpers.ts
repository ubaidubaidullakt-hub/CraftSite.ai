import type {
  GitHubPushConflict,
  ProjectFile,
  PublishedSiteRecord,
} from '../types/craftsite';
import { inferMimeType, isTextFilePath, validateProjectPath } from './pathValidation';

export interface CraftSiteBackupBundle {
  format: 'craftsite-project-backup-v1';
  exportedAt: number;
  projectId: string;
  projectName: string;
  description: string;
  files: Array<{
    path: string;
    mimeType: string;
    encoding: 'utf8' | 'base64';
    content: string;
  }>;
}

export function serializeProjectBackupBundle(params: {
  projectId: string;
  projectName: string;
  description?: string;
  files: ProjectFile[];
}): string {
  const bundle: CraftSiteBackupBundle = {
    format: 'craftsite-project-backup-v1',
    exportedAt: Date.now(),
    projectId: params.projectId,
    projectName: params.projectName,
    description: params.description || '',
    files: params.files
      .filter((f) => f.type === 'file')
      .map((f) => ({
        path: f.path,
        mimeType: f.mimeType || inferMimeType(f.path),
        encoding: f.encoding,
        content: f.content,
      })),
  };
  return JSON.stringify(bundle, null, 2);
}

export function parseProjectBackupBundle(rawJson: string): {
  valid: boolean;
  bundle?: CraftSiteBackupBundle;
  files: Array<{
    path: string;
    mimeType: string;
    encoding: 'utf8' | 'base64';
    content: string;
  }>;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson) as Partial<CraftSiteBackupBundle>;
    if (parsed.format !== 'craftsite-project-backup-v1' || !Array.isArray(parsed.files)) {
      return {
        valid: false,
        files: [],
        error: 'Selected file is not a valid CraftSite project backup bundle.',
      };
    }
    const cleanFiles: Array<{
      path: string;
      mimeType: string;
      encoding: 'utf8' | 'base64';
      content: string;
    }> = [];
    for (const entry of parsed.files) {
      if (!entry || typeof entry.path !== 'string' || typeof entry.content !== 'string') {
        continue;
      }
      const pathCheck = validateProjectPath(entry.path);
      if (!pathCheck.valid) continue;
      cleanFiles.push({
        path: pathCheck.normalized,
        mimeType: entry.mimeType || inferMimeType(pathCheck.normalized),
        encoding: entry.encoding === 'base64' ? 'base64' : 'utf8',
        content: entry.content,
      });
    }
    return {
      valid: true,
      bundle: parsed as CraftSiteBackupBundle,
      files: cleanFiles,
    };
  } catch (err) {
    return {
      valid: false,
      files: [],
      error: err instanceof Error ? err.message : 'Unable to parse backup JSON.',
    };
  }
}

export function detectGitHubFileConflicts(params: {
  localFiles: Array<{ path: string; expectedSha?: string | null }>;
  remoteTreeShas: Record<string, string>;
}): GitHubPushConflict[] {
  const conflicts: GitHubPushConflict[] = [];
  for (const item of params.localFiles) {
    const remoteSha = params.remoteTreeShas[item.path] || null;
    if (item.expectedSha && !remoteSha) {
      conflicts.push({
        path: item.path,
        expectedSha: item.expectedSha,
        remoteSha: null,
        reason: 'deleted_remotely',
      });
    } else if (item.expectedSha && remoteSha && item.expectedSha !== remoteSha) {
      conflicts.push({
        path: item.path,
        expectedSha: item.expectedSha,
        remoteSha,
        reason: 'modified_remotely',
      });
    } else if (!item.expectedSha && remoteSha) {
      // Remote file already exists on branch while local has no known base SHA
      conflicts.push({
        path: item.path,
        expectedSha: null,
        remoteSha,
        reason: 'modified_remotely',
      });
    }
  }
  return conflicts;
}

export function decodeRemoteFileToProjectEntry(params: {
  path: string;
  base64Content: string;
}): {
  path: string;
  mimeType: string;
  encoding: 'utf8' | 'base64';
  content: string;
} | null {
  const check = validateProjectPath(params.path);
  if (!check.valid) return null;
  const cleanB64 = params.base64Content.replace(/\s+/g, '');
  if (isTextFilePath(check.normalized)) {
    try {
      const binary = atob(cleanB64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const utf8 = new TextDecoder().decode(bytes);
      return {
        path: check.normalized,
        mimeType: inferMimeType(check.normalized),
        encoding: 'utf8',
        content: utf8,
      };
    } catch {
      return null;
    }
  }
  return {
    path: check.normalized,
    mimeType: inferMimeType(check.normalized),
    encoding: 'base64',
    content: cleanB64,
  };
}

export interface PublishedSiteSearchHit {
  slug: string;
  siteTitle: string;
  ownerName: string;
  updatedAt: number;
  exactMatch: boolean;
}

/**
 * Filters public /publishedSites safely for exact & partial slug discovery,
 * strictly excluding disabled sites and never exposing private user email/PII.
 */
export function searchPublishedSiteSlugs(
  sites: Record<string, Partial<PublishedSiteRecord>> | null | undefined,
  rawQuery: string
): PublishedSiteSearchHit[] {
  if (!sites || typeof sites !== 'object') return [];
  const q = rawQuery.trim().toLowerCase().replace(/^\/+/, '');
  if (!q) return [];

  const hits: PublishedSiteSearchHit[] = [];
  for (const [key, site] of Object.entries(sites)) {
    if (!site || site.status === 'disabled') continue;
    const slug = String(site.slug || key || '').toLowerCase();
    if (!slug) continue;
    const titleLower = String(site.siteTitle || '').toLowerCase();
    const exactMatch = slug === q;
    const slugMatch = slug.includes(q);
    const titleMatch = titleLower.includes(q);
    if (!exactMatch && !slugMatch && !titleMatch) continue;
    hits.push({
      slug,
      siteTitle: String(site.siteTitle || slug),
      ownerName: String(site.ownerName || 'CraftSite Creator'),
      updatedAt: Number(site.updatedAt || site.publishedAt || 0),
      exactMatch,
    });
  }

  return hits.sort((a, b) => {
    if (a.exactMatch !== b.exactMatch) return a.exactMatch ? -1 : 1;
    const startsA = a.slug.startsWith(q) ? 1 : 0;
    const startsB = b.slug.startsWith(q) ? 1 : 0;
    if (startsA !== startsB) return startsB - startsA;
    const slugIncA = a.slug.includes(q) ? 1 : 0;
    const slugIncB = b.slug.includes(q) ? 1 : 0;
    if (slugIncA !== slugIncB) return slugIncB - slugIncA;
    return b.updatedAt - a.updatedAt;
  });
}

/**
 * Generates collision-free download filenames (`file.zip` -> `file (1).zip`, `file (2).zip`).
 */
export function resolveUniqueDownloadFilename(
  desiredName: string,
  existingNames: Set<string> | string[]
): string {
  const existing = existingNames instanceof Set ? existingNames : new Set(existingNames);
  const trimmed = desiredName.trim() || 'download';
  if (!existing.has(trimmed)) return trimmed;
  const dotIdx = trimmed.lastIndexOf('.');
  const base = dotIdx > 0 ? trimmed.slice(0, dotIdx) : trimmed;
  const ext = dotIdx > 0 ? trimmed.slice(dotIdx) : '';
  let counter = 1;
  while (existing.has(`${base} (${counter})${ext}`)) {
    counter += 1;
  }
  return `${base} (${counter})${ext}`;
}
