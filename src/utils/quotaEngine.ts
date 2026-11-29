import type {
  PlanLimits,
  ProjectFile,
  StorageQuotaSummary,
} from '../types/craftsite';

export interface QuotaCheckInput {
  limits: PlanLimits;
  existingFiles: ProjectFile[];
  incomingFiles: {
    path: string;
    type: 'file' | 'folder';
    originalSize: number;
    encodedSize: number;
  }[];
  zipArchiveSizeBytes?: number;
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: string;
  projectedBytes: number;
  projectedFileCount: number;
  projectedFolderCount: number;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function calculateProjectMetrics(files: ProjectFile[]): {
  fileCount: number;
  folderCount: number;
  totalEncodedBytes: number;
} {
  let fileCount = 0;
  let folderCount = 0;
  let totalEncodedBytes = 0;
  for (const item of files) {
    if (item.type === 'folder') {
      folderCount += 1;
    } else {
      fileCount += 1;
      totalEncodedBytes += item.encodedSize || 0;
    }
  }
  return { fileCount, folderCount, totalEncodedBytes };
}

export function buildStorageQuotaSummary(
  files: ProjectFile[],
  limits: PlanLimits
): StorageQuotaSummary {
  const { fileCount, folderCount, totalEncodedBytes } = calculateProjectMetrics(files);
  const limitBytes = Math.max(1, limits.maxProjectStorageBytes || 1);
  const remainingBytes = Math.max(0, limitBytes - totalEncodedBytes);
  const usagePct = Math.min(100, Number(((totalEncodedBytes / limitBytes) * 100).toFixed(1)));

  const maxFiles = Math.max(1, limits.maxFilesPerProject || 1);
  const maxFolders = Math.max(0, limits.maxFoldersPerProject ?? 1);
  const remainingFileSlots = Math.max(0, maxFiles - fileCount);
  const remainingFolderSlots = Math.max(0, maxFolders - folderCount);

  const warningPct = Math.min(99, Math.max(10, limits.warningThresholdPct ?? 80));
  const fileUsagePct = (fileCount / maxFiles) * 100;
  const folderUsagePct = maxFolders > 0 ? (folderCount / maxFolders) * 100 : 0;
  const isNearLimit =
    usagePct >= warningPct || fileUsagePct >= warningPct || folderUsagePct >= warningPct;
  const isAtOrOverLimit =
    totalEncodedBytes >= limitBytes ||
    fileCount >= maxFiles ||
    (maxFolders > 0 && folderCount >= maxFolders);

  const overQuotaReasons: string[] = [];
  if (totalEncodedBytes > limitBytes) {
    overQuotaReasons.push(
      `Storage used (${formatBytes(totalEncodedBytes)}) exceeds plan limit (${formatBytes(limitBytes)}).`
    );
  }
  if (fileCount > maxFiles) {
    overQuotaReasons.push(`File count (${fileCount}) exceeds plan limit (${maxFiles}).`);
  }
  if (folderCount > maxFolders) {
    overQuotaReasons.push(`Folder count (${folderCount}) exceeds plan limit (${maxFolders}).`);
  }
  const isOverQuota = overQuotaReasons.length > 0;

  const heaviestFiles = files
    .filter((f) => f.type === 'file')
    .sort((a, b) => (b.encodedSize || 0) - (a.encodedSize || 0))
    .slice(0, 5)
    .map((f) => ({
      path: f.path,
      encodedSize: f.encodedSize || 0,
      percentOfLimit: Number((((f.encodedSize || 0) / limitBytes) * 100).toFixed(1)),
    }));

  return {
    usedBytes: totalEncodedBytes,
    limitBytes,
    remainingBytes,
    usagePct,
    fileCount,
    maxFiles,
    remainingFileSlots,
    folderCount,
    maxFolders,
    remainingFolderSlots,
    isNearLimit,
    isAtOrOverLimit,
    isOverQuota,
    overQuotaReasons,
    heaviestFiles,
  };
}

export function checkUploadAndStorageQuota(
  input: QuotaCheckInput
): QuotaCheckResult {
  const { limits, existingFiles, incomingFiles, zipArchiveSizeBytes } = input;

  if (
    typeof zipArchiveSizeBytes === 'number' &&
    zipArchiveSizeBytes > limits.maxZipUploadBytes
  ) {
    return {
      allowed: false,
      reason: `ZIP archive (${formatBytes(zipArchiveSizeBytes)}) exceeds your plan limit of ${formatBytes(limits.maxZipUploadBytes)}.`,
      projectedBytes: 0,
      projectedFileCount: 0,
      projectedFolderCount: 0,
    };
  }

  let extractedBytes = 0;
  for (const inc of incomingFiles) {
    if (inc.type === 'file') {
      if (inc.originalSize > limits.maxFileSizeBytes) {
        return {
          allowed: false,
          reason: `File "${inc.path}" (${formatBytes(inc.originalSize)}) exceeds the ${formatBytes(limits.maxFileSizeBytes)} per-file limit.`,
          projectedBytes: 0,
          projectedFileCount: 0,
          projectedFolderCount: 0,
        };
      }
      if (inc.encodedSize > limits.maxFileSizeBytes * 1.4) {
        return {
          allowed: false,
          reason: `Encoded size of "${inc.path}" (${formatBytes(inc.encodedSize)}) exceeds safe RTDB storage thresholds.`,
          projectedBytes: 0,
          projectedFileCount: 0,
          projectedFolderCount: 0,
        };
      }
      extractedBytes += inc.encodedSize;
    }
  }

  if (
    typeof zipArchiveSizeBytes === 'number' &&
    extractedBytes > limits.maxZipExtractedBytes
  ) {
    return {
      allowed: false,
      reason: `Extracted ZIP content (${formatBytes(extractedBytes)}) exceeds your plan limit of ${formatBytes(limits.maxZipExtractedBytes)}.`,
      projectedBytes: 0,
      projectedFileCount: 0,
      projectedFolderCount: 0,
    };
  }

  // Merge existing + incoming by path to accurately compute replacements vs additions
  const map = new Map<
    string,
    { type: 'file' | 'folder'; encodedSize: number }
  >();
  for (const existing of existingFiles) {
    map.set(existing.path, {
      type: existing.type,
      encodedSize: existing.encodedSize || 0,
    });
  }
  for (const inc of incomingFiles) {
    map.set(inc.path, {
      type: inc.type,
      encodedSize: inc.encodedSize || 0,
    });
  }

  let projectedBytes = 0;
  let projectedFileCount = 0;
  let projectedFolderCount = 0;
  for (const entry of map.values()) {
    if (entry.type === 'folder') {
      projectedFolderCount += 1;
    } else {
      projectedFileCount += 1;
      projectedBytes += entry.encodedSize;
    }
  }

  if (projectedFileCount > limits.maxFilesPerProject) {
    return {
      allowed: false,
      reason: `Project would reach ${projectedFileCount} files, exceeding the ${limits.maxFilesPerProject}-file plan limit.`,
      projectedBytes,
      projectedFileCount,
      projectedFolderCount,
    };
  }

  if (projectedFolderCount > limits.maxFoldersPerProject) {
    return {
      allowed: false,
      reason: `Project would reach ${projectedFolderCount} folders, exceeding the ${limits.maxFoldersPerProject}-folder plan limit.`,
      projectedBytes,
      projectedFileCount,
      projectedFolderCount,
    };
  }

  if (projectedBytes > limits.maxProjectStorageBytes) {
    return {
      allowed: false,
      reason: `Total project storage (${formatBytes(projectedBytes)}) exceeds your ${formatBytes(limits.maxProjectStorageBytes)} plan limit.`,
      projectedBytes,
      projectedFileCount,
      projectedFolderCount,
    };
  }

  return {
    allowed: true,
    projectedBytes,
    projectedFileCount,
    projectedFolderCount,
  };
}
