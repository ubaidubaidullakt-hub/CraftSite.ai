import JSZip from 'jszip';
import { ref, update } from 'firebase/database';
import { db } from '../../config/firebase';
import type { PlanLimits, ProjectFile } from '../../types/craftsite';
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  isTextFilePath,
  validateProjectPath,
} from '../../utils/pathValidation';
import { checkUploadAndStorageQuota } from '../../utils/quotaEngine';
import {
  buildFileRecord,
  buildFolderRecord,
  listProjectFiles,
} from '../firebase/rtdbService';

export async function uploadFilesToProject(params: {
  uid: string;
  projectId: string;
  fileList: FileList | File[];
  limits: PlanLimits;
  existingFiles: ProjectFile[];
  targetFolder?: string;
}): Promise<ProjectFile[]> {
  const files = Array.from(params.fileList);
  const now = Date.now();
  const records: ProjectFile[] = [];

  for (const file of files) {
    const rawRel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name;
    const joinedPath = params.targetFolder
      ? `${params.targetFolder.replace(/\/+$/, '')}/${rawRel}`
      : rawRel;
    const v = validateProjectPath(joinedPath, params.limits.maxNestingDepth);
    if (!v.valid) {
      throw new Error(v.error);
    }

    if (file.size > params.limits.maxFileSizeBytes) {
      throw new Error(
        `File "${v.normalized}" exceeds the maximum individual file size limit.`
      );
    }

    // Ensure parent folders
    const segs = v.normalized.split('/');
    for (let i = 1; i < segs.length; i += 1) {
      const folderPath = segs.slice(0, i).join('/');
      if (
        !params.existingFiles.some(
          (f) => f.type === 'folder' && f.path === folderPath
        ) &&
        !records.some((f) => f.type === 'folder' && f.path === folderPath)
      ) {
        records.push(buildFolderRecord(folderPath, now));
      }
    }

    if (isTextFilePath(v.normalized)) {
      const text = await file.text();
      records.push(buildFileRecord(v.normalized, text, now, 'utf8', file.size));
    } else {
      const buf = await file.arrayBuffer();
      const b64 = arrayBufferToBase64(buf);
      records.push(buildFileRecord(v.normalized, b64, now, 'base64', file.size));
    }
  }

  const quota = checkUploadAndStorageQuota({
    limits: params.limits,
    existingFiles: params.existingFiles,
    incomingFiles: records.map((r) => ({
      path: r.path,
      type: r.type,
      originalSize: r.originalSize,
      encodedSize: r.encodedSize,
    })),
  });

  if (!quota.allowed) {
    throw new Error(quota.reason || 'Quota exceeded.');
  }

  const updates: Record<string, ProjectFile | number> = {};
  for (const rec of records) {
    updates[`projectFiles/${params.uid}/${params.projectId}/${rec.id}`] = rec;
  }
  updates[`userProjects/${params.uid}/${params.projectId}/fileCount`] =
    quota.projectedFileCount;
  updates[`userProjects/${params.uid}/${params.projectId}/folderCount`] =
    quota.projectedFolderCount;
  updates[`userProjects/${params.uid}/${params.projectId}/totalEncodedBytes`] =
    quota.projectedBytes;
  updates[`userProjects/${params.uid}/${params.projectId}/updatedAt`] = now;

  await update(ref(db), updates);
  return listProjectFiles(params.uid, params.projectId);
}

export async function extractZipIntoProject(params: {
  uid: string;
  projectId: string;
  zipFile: File;
  limits: PlanLimits;
  existingFiles: ProjectFile[];
}): Promise<{ files: ProjectFile[]; extractedCount: number }> {
  if (params.zipFile.size > params.limits.maxZipUploadBytes) {
    throw new Error(
      `ZIP archive exceeds your plan upload limit (${(params.limits.maxZipUploadBytes / (1024 * 1024)).toFixed(1)} MB).`
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(params.zipFile);
  } catch {
    throw new Error('Could not read ZIP archive. Ensure the file is a valid .zip.');
  }

  const now = Date.now();
  const records: ProjectFile[] = [];
  const entries = Object.values(zip.files);

  // Detect optional single top-level wrapper folder (common in GitHub/export zips)
  const nonMacPaths = entries
    .filter((e) => !e.dir && !e.name.startsWith('__MACOSX') && !e.name.endsWith('.DS_Store'))
    .map((e) => e.name.replace(/^\/+/, ''));

  let stripRootPrefix = '';
  if (nonMacPaths.length > 0 && nonMacPaths.every((p) => p.includes('/'))) {
    const firstSeg = nonMacPaths[0].split('/')[0];
    if (nonMacPaths.every((p) => p.startsWith(`${firstSeg}/`))) {
      stripRootPrefix = `${firstSeg}/`;
    }
  }

  for (const entry of entries) {
    if (entry.name.startsWith('__MACOSX') || entry.name.endsWith('.DS_Store')) {
      continue;
    }
    let rel = entry.name.replace(/^\/+/, '');
    if (stripRootPrefix && rel.startsWith(stripRootPrefix)) {
      rel = rel.slice(stripRootPrefix.length);
    }
    rel = rel.replace(/\/+$/, '');
    if (!rel) continue;

    const v = validateProjectPath(rel, params.limits.maxNestingDepth);
    if (!v.valid) {
      throw new Error(`Invalid entry in ZIP "${entry.name}": ${v.error}`);
    }

    if (entry.dir) {
      if (!records.some((r) => r.type === 'folder' && r.path === v.normalized)) {
        records.push(buildFolderRecord(v.normalized, now));
      }
      continue;
    }

    // Ensure parent folders
    const segs = v.normalized.split('/');
    for (let i = 1; i < segs.length; i += 1) {
      const folderPath = segs.slice(0, i).join('/');
      if (
        !params.existingFiles.some(
          (f) => f.type === 'folder' && f.path === folderPath
        ) &&
        !records.some((f) => f.type === 'folder' && f.path === folderPath)
      ) {
        records.push(buildFolderRecord(folderPath, now));
      }
    }

    const uint8 = await entry.async('uint8array');
    if (isTextFilePath(v.normalized)) {
      const text = new TextDecoder().decode(uint8);
      records.push(
        buildFileRecord(v.normalized, text, now, 'utf8', uint8.byteLength)
      );
    } else {
      const b64 = arrayBufferToBase64(uint8.buffer as ArrayBuffer);
      records.push(
        buildFileRecord(v.normalized, b64, now, 'base64', uint8.byteLength)
      );
    }
  }

  const quota = checkUploadAndStorageQuota({
    limits: params.limits,
    existingFiles: params.existingFiles,
    zipArchiveSizeBytes: params.zipFile.size,
    incomingFiles: records.map((r) => ({
      path: r.path,
      type: r.type,
      originalSize: r.originalSize,
      encodedSize: r.encodedSize,
    })),
  });

  if (!quota.allowed) {
    throw new Error(quota.reason || 'ZIP quota check failed.');
  }

  const updates: Record<string, ProjectFile | number> = {};
  for (const rec of records) {
    updates[`projectFiles/${params.uid}/${params.projectId}/${rec.id}`] = rec;
  }
  updates[`userProjects/${params.uid}/${params.projectId}/fileCount`] =
    quota.projectedFileCount;
  updates[`userProjects/${params.uid}/${params.projectId}/folderCount`] =
    quota.projectedFolderCount;
  updates[`userProjects/${params.uid}/${params.projectId}/totalEncodedBytes`] =
    quota.projectedBytes;
  updates[`userProjects/${params.uid}/${params.projectId}/updatedAt`] = now;

  await update(ref(db), updates);
  const nextFiles = await listProjectFiles(params.uid, params.projectId);
  return {
    files: nextFiles,
    extractedCount: records.filter((r) => r.type === 'file').length,
  };
}

export async function exportProjectAsZip(
  projectName: string,
  files: ProjectFile[]
): Promise<void> {
  const zip = new JSZip();
  for (const item of files) {
    if (item.type === 'folder') {
      zip.folder(item.path);
    } else if (item.encoding === 'base64') {
      zip.file(item.path, base64ToUint8Array(item.content));
    } else {
      zip.file(item.path, item.content);
    }
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${projectName.toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'craftsite-project'}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function downloadSingleProjectFile(file: ProjectFile): void {
  const blob =
    file.encoding === 'base64'
      ? new Blob([base64ToUint8Array(file.content).buffer as ArrayBuffer], {
          type: file.mimeType,
        })
      : new Blob([file.content], { type: file.mimeType || 'text/plain' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
