import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import appletConfig from '../../../firebase-applet-config.json';
import type {
  GoogleDriveFileItem,
  GoogleDriveQuotaInfo,
  GoogleDriveUserInfo,
  ProjectFile,
} from '../../types/craftsite';
import {
  base64ToUint8Array,
  inferMimeType,
  isTextFilePath,
  validateProjectPath,
} from '../../utils/pathValidation';
import {
  parseProjectBackupBundle,
  serializeProjectBackupBundle,
} from '../../utils/integrationHelpers';

const DRIVE_APP_NAME = 'craftsite-google-drive';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
];

// Strictly module memory only — never written to localStorage, sessionStorage, or RTDB
let cachedDriveToken: string | null = null;
let cachedDriveTokenExpiresAt = 0;
let cachedDriveUser: GoogleDriveUserInfo | null = null;

function getDriveAuth(): Auth {
  const existing = getApps().find((a) => a.name === DRIVE_APP_NAME);
  const driveApp: FirebaseApp =
    existing ||
    initializeApp(
      {
        apiKey: appletConfig.apiKey,
        authDomain: appletConfig.authDomain,
        projectId: appletConfig.projectId,
        storageBucket: appletConfig.storageBucket,
        messagingSenderId: appletConfig.messagingSenderId,
        appId: appletConfig.appId,
      },
      DRIVE_APP_NAME
    );
  return getAuth(driveApp);
}

export function clearGoogleDriveSessionMemory(): void {
  cachedDriveToken = null;
  cachedDriveTokenExpiresAt = 0;
  cachedDriveUser = null;
}

export function isGoogleDriveConnectedInMemory(): boolean {
  return Boolean(cachedDriveToken && Date.now() < cachedDriveTokenExpiresAt - 15_000);
}

export function getCachedDriveUser(): GoogleDriveUserInfo | null {
  return isGoogleDriveConnectedInMemory() ? cachedDriveUser : null;
}

export async function connectGoogleDrive(): Promise<{
  user: GoogleDriveUserInfo;
  quota: GoogleDriveQuotaInfo;
}> {
  const driveAuth = getDriveAuth();
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'consent select_account',
    access_type: 'online',
  });

  try {
    const result = await signInWithPopup(driveAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    if (!accessToken) {
      throw new Error(
        'Google authorization succeeded, but no Drive access token was returned. Please grant Drive permissions and retry.'
      );
    }

    cachedDriveToken = accessToken;
    cachedDriveTokenExpiresAt = Date.now() + 50 * 60 * 1000;
    cachedDriveUser = {
      displayName: result.user.displayName || 'Google Drive User',
      emailAddress: result.user.email || '',
      photoLink: result.user.photoURL || undefined,
    };

    const about = await getDriveAboutInfo();
    cachedDriveUser = about.user;
    return about;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Google Drive authorization popup was closed before completing.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Browser blocked the Google sign-in popup. Allow popups for CraftSite and retry.');
    }
    if (code === 'auth/cancelled-popup-request') {
      throw new Error('Another sign-in popup was already open.');
    }
    throw err instanceof Error ? err : new Error('Failed to connect Google Drive.');
  }
}

export async function disconnectGoogleDrive(): Promise<void> {
  const token = cachedDriveToken;
  clearGoogleDriveSessionMemory();
  if (token) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
    }).catch(() => {});
  }
  try {
    const driveAuth = getDriveAuth();
    await signOut(driveAuth);
  } catch {
    // Ignore secondary signout cleanup errors
  }
}

async function driveFetch(pathOrFullUrl: string, init: RequestInit = {}): Promise<Response> {
  if (!isGoogleDriveConnectedInMemory() || !cachedDriveToken) {
    throw new Error('Google Drive session is not connected or has expired. Please reconnect with Google.');
  }
  const url = pathOrFullUrl.startsWith('http')
    ? pathOrFullUrl
    : `${DRIVE_API_BASE}${pathOrFullUrl}`;
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${cachedDriveToken}`,
      ...(init.headers || {}),
    },
  });

  if (resp.status === 401) {
    clearGoogleDriveSessionMemory();
    throw new Error('Google Drive authorization expired (401). Please click Sign in with Google again.');
  }
  if (resp.status === 403) {
    const body = await resp.json().catch(() => ({})) as { error?: { message?: string } };
    const msg = body?.error?.message || '';
    if (/quota|storageQuotaExceeded/i.test(msg)) {
      throw new Error('Google Drive storage quota exceeded (403). Free up space in Google Drive and retry.');
    }
    throw new Error(msg || 'Google Drive denied permission (403). Ensure Drive scopes were granted.');
  }
  if (!resp.ok) {
    const body = await resp.json().catch(() => ({})) as { error?: { message?: string } };
    throw new Error(body?.error?.message || `Google Drive request failed (HTTP ${resp.status}).`);
  }
  return resp;
}

export async function getDriveAboutInfo(): Promise<{
  user: GoogleDriveUserInfo;
  quota: GoogleDriveQuotaInfo;
}> {
  const resp = await driveFetch('/about?fields=user(displayName,emailAddress,photoLink),storageQuota(limit,usage,usageInDrive)');
  const data = (await resp.json()) as {
    user?: { displayName?: string; emailAddress?: string; photoLink?: string };
    storageQuota?: { limit?: string; usage?: string; usageInDrive?: string };
  };
  const user: GoogleDriveUserInfo = {
    displayName: data.user?.displayName || cachedDriveUser?.displayName || 'Google Drive User',
    emailAddress: data.user?.emailAddress || cachedDriveUser?.emailAddress || '',
    photoLink: data.user?.photoLink || cachedDriveUser?.photoLink,
  };
  cachedDriveUser = user;
  const quota: GoogleDriveQuotaInfo = {
    limitBytes: data.storageQuota?.limit ? Number(data.storageQuota.limit) : null,
    usageBytes: Number(data.storageQuota?.usage || 0),
    usageInDriveBytes: Number(data.storageQuota?.usageInDrive || 0),
  };
  return { user, quota };
}

export async function listDriveFolderContents(params: {
  folderId?: string;
  searchQuery?: string;
}): Promise<GoogleDriveFileItem[]> {
  const parentId = params.folderId || 'root';
  const clauses = ['trashed = false'];
  if (params.searchQuery && params.searchQuery.trim()) {
    const safeQ = params.searchQuery.trim().replace(/'/g, "\\'");
    clauses.push(`name contains '${safeQ}'`);
  } else {
    clauses.push(`'${parentId}' in parents`);
  }

  const query = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,mimeType,size,modifiedTime,parents,webViewLink)',
    orderBy: 'folder,modifiedTime desc',
    pageSize: '60',
  });
  const resp = await driveFetch(`/files?${query.toString()}`);
  const data = (await resp.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime?: string;
      parents?: string[];
      webViewLink?: string;
    }>;
  };
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    sizeBytes: f.size ? Number(f.size) : undefined,
    modifiedTime: f.modifiedTime,
    parents: f.parents,
    webViewLink: f.webViewLink,
    isFolder: f.mimeType === 'application/vnd.google-apps.folder',
  }));
}

export async function createDriveFolder(params: {
  name: string;
  parentId?: string;
}): Promise<GoogleDriveFileItem> {
  const resp = await driveFetch('/files?fields=id,name,mimeType,modifiedTime,parents,webViewLink', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: params.name.trim(),
      mimeType: 'application/vnd.google-apps.folder',
      ...(params.parentId && params.parentId !== 'root' ? { parents: [params.parentId] } : {}),
    }),
  });
  const f = (await resp.json()) as {
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    parents?: string[];
    webViewLink?: string;
  };
  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime,
    parents: f.parents,
    webViewLink: f.webViewLink,
    isFolder: true,
  };
}

export async function ensureCraftSiteBackupFolder(): Promise<GoogleDriveFileItem> {
  const q = new URLSearchParams({
    q: "name = 'CraftSite Backups' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    pageSize: '1',
  });
  const existing = await driveFetch(`/files?${q.toString()}`);
  const data = (await existing.json()) as { files?: Array<{ id: string; name: string; mimeType: string; webViewLink?: string }> };
  if (data.files && data.files.length > 0) {
    return {
      ...data.files[0],
      isFolder: true,
    };
  }
  return createDriveFolder({ name: 'CraftSite Backups' });
}

async function uploadMultipartToDrive(params: {
  name: string;
  mimeType: string;
  contentBytes: Uint8Array;
  parentId?: string;
}): Promise<GoogleDriveFileItem> {
  if (!isGoogleDriveConnectedInMemory() || !cachedDriveToken) {
    throw new Error('Google Drive is not connected.');
  }
  const metadata = {
    name: params.name,
    mimeType: params.mimeType,
    ...(params.parentId && params.parentId !== 'root' ? { parents: [params.parentId] } : {}),
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  const normalizedBytes = new Uint8Array(params.contentBytes.byteLength);
  normalizedBytes.set(params.contentBytes);
  form.append('file', new Blob([normalizedBytes.buffer], { type: params.mimeType }));

  const resp = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cachedDriveToken}`,
      },
      body: form,
    }
  );
  if (resp.status === 401) {
    clearGoogleDriveSessionMemory();
    throw new Error('Google Drive session expired (401). Reconnect and retry.');
  }
  if (!resp.ok) {
    const errBody = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errBody?.error?.message || `Google Drive upload failed (HTTP ${resp.status}).`);
  }
  const f = (await resp.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    modifiedTime?: string;
    webViewLink?: string;
  };
  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    sizeBytes: f.size ? Number(f.size) : undefined,
    modifiedTime: f.modifiedTime,
    webViewLink: f.webViewLink,
    isFolder: false,
  };
}

export async function exportProjectBackupToDrive(params: {
  projectId: string;
  projectName: string;
  description?: string;
  files: ProjectFile[];
  parentFolderId?: string;
  onProgress?: (pct: number, status: string) => void;
}): Promise<GoogleDriveFileItem> {
  params.onProgress?.(20, 'Serializing project backup bundle...');
  const jsonText = serializeProjectBackupBundle({
    projectId: params.projectId,
    projectName: params.projectName,
    description: params.description,
    files: params.files,
  });
  let targetParent = params.parentFolderId;
  if (!targetParent) {
    params.onProgress?.(45, 'Locating CraftSite Backups folder in Google Drive...');
    const folder = await ensureCraftSiteBackupFolder();
    targetParent = folder.id;
  }
  params.onProgress?.(70, 'Uploading backup to Google Drive...');
  const safeName = params.projectName.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
  const fileName = `${safeName}-backup-${new Date().toISOString().slice(0, 10)}.craftsite.json`;
  const uploaded = await uploadMultipartToDrive({
    name: fileName,
    mimeType: 'application/json',
    contentBytes: new TextEncoder().encode(jsonText),
    parentId: targetParent,
  });
  params.onProgress?.(100, 'Backup uploaded to Google Drive.');
  return uploaded;
}

export async function syncSelectedFilesToDrive(params: {
  files: ProjectFile[];
  parentFolderId: string;
  onProgress?: (completed: number, total: number, currentPath: string) => void;
}): Promise<{ uploaded: GoogleDriveFileItem[] }> {
  const realFiles = params.files.filter((f) => f.type === 'file');
  const uploaded: GoogleDriveFileItem[] = [];
  for (let i = 0; i < realFiles.length; i += 1) {
    const f = realFiles[i];
    params.onProgress?.(i, realFiles.length, f.path);
    const bytes =
      f.encoding === 'base64'
        ? base64ToUint8Array(f.content)
        : new TextEncoder().encode(f.content);
    const created = await uploadMultipartToDrive({
      name: f.path.replace(/\//g, '__'),
      mimeType: f.mimeType || inferMimeType(f.path),
      contentBytes: bytes,
      parentId: params.parentFolderId,
    });
    uploaded.push(created);
  }
  params.onProgress?.(realFiles.length, realFiles.length, 'Complete');
  return { uploaded };
}

export async function downloadDriveFileTextOrBytes(
  file: GoogleDriveFileItem
): Promise<{ name: string; bytes: Uint8Array; text: string | null }> {
  if (file.mimeType.startsWith('application/vnd.google-apps.')) {
    const exportMime = file.mimeType.includes('document')
      ? 'text/plain'
      : file.mimeType.includes('spreadsheet')
        ? 'text/csv'
        : 'text/plain';
    const resp = await driveFetch(`/files/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent(exportMime)}`);
    const text = await resp.text();
    return {
      name: file.name,
      bytes: new TextEncoder().encode(text),
      text,
    };
  }
  const resp = await driveFetch(`/files/${encodeURIComponent(file.id)}?alt=media`);
  const buf = await resp.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let text: string | null = null;
  if (isTextFilePath(file.name) || file.name.endsWith('.craftsite.json') || file.mimeType.startsWith('text/') || file.mimeType.includes('json')) {
    text = new TextDecoder().decode(bytes);
  }
  return { name: file.name, bytes, text };
}

export async function restoreOrImportDriveFile(
  file: GoogleDriveFileItem
): Promise<{
  kind: 'backup_bundle' | 'single_file';
  files: Array<{ path: string; mimeType: string; encoding: 'utf8' | 'base64'; content: string }>;
  backupProjectName?: string;
}> {
  const downloaded = await downloadDriveFileTextOrBytes(file);
  if (downloaded.text && file.name.endsWith('.craftsite.json')) {
    const parsed = parseProjectBackupBundle(downloaded.text);
    if (parsed.valid) {
      return {
        kind: 'backup_bundle',
        files: parsed.files,
        backupProjectName: parsed.bundle?.projectName,
      };
    }
  }
  const cleanName = file.name.includes('__') ? file.name.replace(/__/g, '/') : file.name;
  const check = validateProjectPath(cleanName);
  const path = check.valid ? check.normalized : validateProjectPath(file.name).normalized || 'imported-drive-file.txt';
  if (downloaded.text !== null) {
    return {
      kind: 'single_file',
      files: [
        {
          path,
          mimeType: inferMimeType(path),
          encoding: 'utf8',
          content: downloaded.text,
        },
      ],
    };
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < downloaded.bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...downloaded.bytes.subarray(i, i + chunkSize));
  }
  return {
    kind: 'single_file',
    files: [
      {
        path,
        mimeType: inferMimeType(path),
        encoding: 'base64',
        content: btoa(binary),
      },
    ],
  };
}
